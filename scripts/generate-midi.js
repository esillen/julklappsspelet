"use strict";

const fs = require("fs");
const path = require("path");

const PPQ = 480;
const events = [];

function noteNumber(name) {
  const match = /^([A-G])(#?)(\d)$/.exec(name);
  if (!match) throw new Error(`Ogiltig not: ${name}`);
  const pitch = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[match[1]] + (match[2] ? 1 : 0);
  return (Number(match[3]) + 1) * 12 + pitch;
}

function variableLength(value) {
  const bytes = [value & 0x7f];
  while ((value >>= 7)) bytes.unshift((value & 0x7f) | 0x80);
  return bytes;
}

function addNote(channel, note, beat, duration, velocity) {
  const midi = typeof note === "number" ? note : noteNumber(note);
  events.push({ tick: Math.round(beat * PPQ), order: 2, bytes: [0x90 | channel, midi, velocity] });
  events.push({ tick: Math.round((beat + duration) * PPQ), order: 1, bytes: [0x80 | channel, midi, 0] });
}

function addMarker(beat, text) {
  const bytes = Buffer.from(text, "utf8");
  events.push({ tick: Math.round(beat * PPQ), order: 0, bytes: [0xff, 0x06, ...variableLength(bytes.length), ...bytes] });
}

function addPhrase(start, phrase, sectionIndex) {
  let beat = start;
  const phraseLength = phrase.reduce((sum, [, duration]) => sum + duration, 0);
  for (const [note, duration] of phrase) {
    if (note !== "R") {
      const progress = (beat - start) / phraseLength;
      const accent = Math.abs((beat - start) % 4) < .01 ? 8 : 0;
      const velocity = Math.min(120, Math.round(92 + progress * 16 + sectionIndex * 2 + accent));
      addNote(0, note, beat, Math.max(.12, duration * .9), velocity);
      if (duration >= 1.5) addNote(3, noteNumber(note) + 12, beat + .04, Math.min(.7, duration * .55), Math.round(34 + progress * 14));
    }
    beat += duration;
  }
  return beat;
}

function chordNotes(symbol) {
  const match = /^([A-G]#?)(m?)(7?)$/.exec(symbol);
  if (!match) throw new Error(`Ogiltigt ackord: ${symbol}`);
  const rootName = match[1];
  const minor = match[2] === "m";
  const root = noteNumber(`${rootName}3`);
  const notes = [root, root + (minor ? 3 : 4), root + 7];
  if (match[3]) notes.push(root + 10);
  return notes;
}

function addDrums(start, end, intense = false, beatsPerBar = 4) {
  const stepsPerBar = beatsPerBar * 4;
  const kickSteps = beatsPerBar === 3 ? [0, 8, 10] : [0, 7, 8, 14];
  const snareSteps = beatsPerBar === 3 ? [4, 10] : [4, 12];
  for (let beat = start; beat < end; beat += .25) {
    const position = Math.round((beat - start) * 4) % stepsPerBar;
    const strongHat = position % 4 === 0;
    addNote(9, strongHat ? 44 : 42, beat, .055, strongHat ? 68 : (position % 2 ? 38 : 49));
    if (position % 2 === 0) addNote(9, 83, beat + .018, .07, strongHat ? 56 : 39);
    if (kickSteps.includes(position)) addNote(9, 36, beat, .12, intense ? 108 : 94);
    if (snareSteps.includes(position)) addNote(9, 38, beat, .11, intense ? 104 : 92);
  }
}

function addArrangement(start, harmony, sectionIndex, beatsPerBar, pickupBeats = 0) {
  let beat = start;
  const end = start + harmony.reduce((sum, [, duration]) => sum + duration, 0);
  harmony.forEach(([symbol, segmentBeats], segment) => {
    const chord = chordNotes(symbol);
    const midpoint = segmentBeats / 2;
    const segmentDuration = segmentBeats - .2;
    const dynamic = .78 + segment / Math.max(1, harmony.length - 1) * .22 + sectionIndex * .025;
    const velocity = value => Math.min(124, Math.round(value * dynamic));
    addNote(1, chord[0] + 12, beat, segmentDuration, velocity(52));
    addNote(1, chord[1] + 12, beat + .03, segmentDuration - .08, velocity(46));
    addNote(1, chord[2] + 12, beat + .06, segmentDuration - .14, velocity(49));
    if (chord[3]) addNote(1, chord[3] + 12, beat + .09, segmentDuration - .2, velocity(35));
    const bassDuration = Math.max(.18, midpoint - .15);
    addNote(2, chord[0], beat, bassDuration, velocity(72));
    if (segmentBeats >= 2) addNote(2, chord[2] - 12, beat + midpoint, bassDuration, velocity(62));
    for (let step = 0; step < Math.round(segmentBeats * 2); step++) {
      addNote(3, chord[(step + sectionIndex) % chord.length] + 24, beat + step * .5, .24, velocity(35 + (step % 4) * 3));
    }
    if (segment % 2 === 0 && segmentBeats >= 2) {
      addNote(4, chord[0] + 12, beat, midpoint - .15, velocity(40));
      addNote(4, chord[2] + 12, beat + midpoint, midpoint - .15, velocity(45));
    }
    addNote(5, chord[0] + 12, beat, .72, velocity(55));
    addNote(5, chord[1] + 12, beat + .03, .68, velocity(48));
    addNote(5, chord[2] + 12, beat + .06, .64, velocity(50));
    if (chord[3]) addNote(5, chord[3] + 12, beat + .09, .58, velocity(38));
    if (segmentBeats >= 2) {
      addNote(5, chord[0] + 12, beat + midpoint, .62, velocity(45));
      addNote(6, chord[(segment + 1) % chord.length] + 24, beat + segmentBeats * .375, .42, velocity(36));
      addNote(6, chord[(segment + 2) % chord.length] + 24, beat + segmentBeats * .875, .24, velocity(40));
    }
    addNote(7, chord[0] + 12, beat + .08, Math.max(.35, segmentDuration - .25), velocity(29));
    addNote(7, chord[2] + 12, beat + .12, Math.max(.3, segmentDuration - .32), velocity(27));
    beat += segmentBeats;
  });
  const downbeat = start + pickupBeats;
  addDrums(downbeat, end, sectionIndex > 0, beatsPerBar);
  addNote(9, 49, downbeat, .3, 74);
}

function addTransition(start, targetRoot, isFinal = false) {
  const root = noteNumber(`${targetRoot}4`);
  const run = [root, root + 2, root + 4, root + 7, root + 9, root + 12, root + 7, root + 11];
  run.forEach((note, index) => addNote(3, note, start + index * .5, .38, 55 + index * 3));
  addNote(1, root - 12, start, 3.85, 40);
  addNote(1, root - 5, start, 3.85, 36);
  addNote(4, root, start + 2, 1.8, 48);
  addNote(5, root, start, .55, 62);
  addNote(5, root + 4, start + 1, .55, 66);
  addNote(6, root + 7, start + 2, .7, 54);
  addNote(7, root - 12, start, 3.8, 38);
  for (let step = 0; step < 8; step++) {
    addNote(9, step % 2 ? 42 : 38, start + step * .5, .09, 58 + step * 4);
    addNote(9, 83, start + step * .5, .08, 52);
  }
  addNote(9, isFinal ? 49 : 57, start + 3.5, .3, 92);
}

const songs = [
  {
    title: "Jingle Bells",
    beatsPerBar: 4,
    harmony: [["C",4],["C",4],["C",4],["C",4],["F",4],["C",4],["D7",4],["G7",4]],
    phrase: [
      ["E5",1],["E5",1],["E5",2],["E5",1],["E5",1],["E5",2],
      ["E5",1],["G5",1],["C5",1.5],["D5",.5],["E5",4],
      ["F5",1],["F5",1],["F5",1.5],["F5",.5],["F5",1],["E5",1],["E5",1],["E5",.5],["E5",.5],
      ["E5",1],["D5",1],["D5",1],["E5",1],["D5",2],["G5",2]
    ]
  },
  {
    title: "Deck the Halls",
    beatsPerBar: 4,
    harmony: [["C",4],["C",4],["G7",4],["C",4],["C",4],["C",4],["F",4],["C",4]],
    phrase: [
      ["G5",1.5],["F5",.5],["E5",1],["D5",1],["C5",1],["D5",1],["E5",1],["C5",1],
      ["D5",.5],["E5",.5],["F5",.5],["D5",.5],["E5",1.5],["D5",.5],["C5",1],["B4",1],["C5",2],
      ["G5",1.5],["F5",.5],["E5",1],["D5",1],["C5",1],["D5",1],["E5",1],["C5",1],
      ["A5",1],["A5",1],["G5",1.5],["F5",.5],["E5",1],["D5",1],["C5",2]
    ]
  },
  {
    title: "O Christmas Tree",
    beatsPerBar: 3,
    pickupBeats: 1,
    harmony: [["G7",1],["C",3],["C",3],["C",3],["C",3],["G7",3],["G7",3],["C",3],["C",3],["C",3],["F",3],["G7",3],["G7",3],["G7",1],["C",4]],
    phrase: [
      ["G4",1],["C5",1.5],["C5",.5],["C5",2],["D5",1],["E5",1.5],["E5",.5],["E5",2],
      ["E5",1],["D5",1],["E5",1],["F5",1],["B4",2],["D5",2],["C5",4],
      ["G5",1],["G5",1],["E5",1.5],["A5",.5],["G5",1],["G5",1],["F5",1.5],["F5",.5],
      ["F5",1],["F5",1],["D5",1],["G5",1],["F5",1],["E5",1],["D5",2],["C5",4]
    ]
  },
  {
    title: "We Wish You a Merry Christmas",
    beatsPerBar: 3,
    pickupBeats: 1,
    harmony: [["G7",1],["C",3],["Am",3],["Dm",3],["G7",3],["C",3],["Am",3],["G7",3],["C",2]],
    phrase: [
      ["G4",1],["C5",1],["C5",.5],["D5",.5],["C5",.5],["B4",.5],["A4",1],["A4",1],
      ["A4",1],["D5",1],["D5",.5],["E5",.5],["D5",.5],["C5",.5],["B4",1],["G4",1],
      ["G4",1],["E5",1],["E5",.5],["F5",.5],["E5",.5],["D5",.5],["C5",1],["A4",1],
      ["G4",.5],["G4",.5],["A4",1],["D5",1],["B4",1],["C5",2]
    ]
  }
];

let cursor = 0;
songs.forEach((song, index) => {
  addMarker(cursor, song.title);
  const phraseEnd = addPhrase(cursor, song.phrase, index);
  const phraseLength = phraseEnd - cursor;
  const harmonyLength = song.harmony.reduce((sum, [, duration]) => sum + duration, 0);
  if (harmonyLength !== phraseLength) {
    throw new Error(`${song.title}: melodin är ${phraseLength} slag men harmoniken är ${harmonyLength}`);
  }
  const sectionEnd = phraseEnd;
  addArrangement(cursor, song.harmony, index, song.beatsPerBar, song.pickupBeats || 0);
  addTransition(sectionEnd, "C", index === songs.length - 1);
  cursor = sectionEnd + 4;
});

events.sort((a, b) => a.tick - b.tick || a.order - b.order);

function chunk(name, data) {
  const header = Buffer.alloc(8);
  header.write(name, 0, 4, "ascii");
  header.writeUInt32BE(data.length, 4);
  return Buffer.concat([header, Buffer.from(data)]);
}

const arrangements = [
  {
    filename: "christmas-medley.mid",
    name: "Nissarnas stora julmedley",
    bpm: 138,
    style: "festive",
    programs: [9, 48, 32, 73, 60, 0, 71, 52]
  },
  {
    filename: "christmas-medley-cozy.mid",
    name: "Nissarnas arkadjulmedley",
    bpm: 128,
    style: "arcade",
    programs: [10, 49, 33, 71, 61, 4, 68, 52]
  },
  {
    filename: "christmas-medley-sparkle.mid",
    name: "Nissarnas gnistrande julmedley",
    bpm: 152,
    style: "sparkle",
    programs: [8, 50, 34, 72, 62, 1, 73, 51]
  }
];

function transformEvent(event, style) {
  const bytes = [...event.bytes];
  const status = bytes[0];
  if (status < 0x80 || status >= 0xf0) return { ...event, bytes };
  const command = status & 0xf0;
  const channel = status & 0x0f;
  if (command !== 0x80 && command !== 0x90) return { ...event, bytes };

  if (style === "arcade") {
    if (command === 0x90 && channel === 9) bytes[2] = Math.min(127, Math.round(bytes[2] * 1.04));
    if (command === 0x90 && (channel === 0 || channel === 2 || channel === 3)) bytes[2] = Math.min(127, Math.round(bytes[2] * 1.1));
  } else if (style === "sparkle") {
    if (command === 0x90 && channel === 9) bytes[2] = Math.min(127, Math.round(bytes[2] * 1.18));
    if (command === 0x90 && (channel === 0 || channel === 3)) bytes[2] = Math.min(127, Math.round(bytes[2] * 1.08));
  }
  return { ...event, bytes };
}

function writeArrangement(arrangement) {
  const microsPerBeat = Math.round(60000000 / arrangement.bpm);
  const trackName = Buffer.from(arrangement.name, "utf8");
  const track = [
    0x00, 0xff, 0x03, ...variableLength(trackName.length), ...trackName,
    0x00, 0xff, 0x51, 0x03, (microsPerBeat >> 16) & 0xff, (microsPerBeat >> 8) & 0xff, microsPerBeat & 0xff,
    0x00, 0xff, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08,
    ...arrangement.programs.flatMap((program, channel) => [0x00, 0xc0 | channel, program])
  ];
  let lastTick = 0;
  for (const sourceEvent of events) {
    const event = transformEvent(sourceEvent, arrangement.style);
    track.push(...variableLength(event.tick - lastTick), ...event.bytes);
    lastTick = event.tick;
  }
  track.push(...variableLength(Math.max(0, Math.round(cursor * PPQ) - lastTick)), 0xff, 0x2f, 0x00);

  const header = Buffer.alloc(6);
  header.writeUInt16BE(0, 0);
  header.writeUInt16BE(1, 2);
  header.writeUInt16BE(PPQ, 4);
  const output = Buffer.concat([chunk("MThd", header), chunk("MTrk", track)]);
  const outputPath = path.join(__dirname, "..", "assets", arrangement.filename);
  fs.writeFileSync(outputPath, output);
  console.log(`Wrote ${outputPath} (${output.length} bytes, ${Math.round(cursor * 60 / arrangement.bpm)} seconds)`);
}

arrangements.forEach(writeArrangement);
