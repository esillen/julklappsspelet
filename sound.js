"use strict";

window.gameSfx = (() => {
  let context;
  let output;
  let noiseBuffer;

  function start() {
    if (!context) {
      context = new AudioContext();
      output = context.createDynamicsCompressor();
      output.threshold.value = -16;
      output.ratio.value = 4;
      output.connect(context.destination);
    }
    context.resume();
  }

  function tone(frequency, startAt, duration, type = "sine", volume = .1, slideTo = frequency) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, startAt);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), startAt + duration);
    gain.gain.setValueAtTime(.0001, startAt);
    gain.gain.exponentialRampToValueAtTime(volume, startAt + .012);
    gain.gain.exponentialRampToValueAtTime(.0001, startAt + duration);
    oscillator.connect(gain).connect(output);
    oscillator.start(startAt);
    oscillator.stop(startAt + duration + .02);
  }

  function noise(startAt, duration, volume, cutoff) {
    if (!noiseBuffer) {
      noiseBuffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();
    source.buffer = noiseBuffer;
    filter.type = "bandpass";
    filter.frequency.value = cutoff;
    filter.Q.value = 1.2;
    gain.gain.setValueAtTime(volume, startAt);
    gain.gain.exponentialRampToValueAtTime(.0001, startAt + duration);
    source.connect(filter).connect(gain).connect(output);
    source.start(startAt);
    source.stop(startAt + duration);
  }

  function chord(frequencies, startAt, duration, volume = .045) {
    frequencies.forEach((frequency, index) => tone(frequency, startAt + index * .018, duration, "triangle", volume));
  }

  function play(name) {
    start();
    const now = context.currentTime + .012;
    if (name === "gift") {
      tone(784, now, .16, "sine", .085);
      tone(1047, now + .07, .22, "sine", .09);
      tone(1568, now + .14, .3, "sine", .065);
    } else if (name === "hit") {
      noise(now, .2, .14, 720);
      tone(150, now, .24, "sawtooth", .11, 58);
    } else if (name === "heal") {
      tone(523, now, .22, "triangle", .07);
      tone(659, now + .1, .24, "triangle", .075);
      tone(1047, now + .2, .38, "sine", .08);
    } else if (name === "win") {
      [523, 659, 784, 1047].forEach((frequency, index) => tone(frequency, now + index * .11, .38, "triangle", .075));
      chord([523, 659, 784, 1047], now + .5, .8, .055);
    } else if (name === "lose") {
      tone(392, now, .38, "triangle", .07, 360);
      tone(330, now + .22, .45, "triangle", .07, 294);
      tone(262, now + .48, .72, "sawtooth", .055, 196);
    }
  }

  return { start, play };
})();
